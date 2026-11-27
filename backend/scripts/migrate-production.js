/**
 * Ordered additive migrate-* scripts. Never runs db:seed.
 * Every exported ensure* function runs on the main database and on each hostel database.
 * Scripts that only talk to the main database (no ensure export) still run once.
 */
require('./loadEnv');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

if (process.env.NODE_ENV === 'production' && !process.argv.includes('--yes')) {
  console.error('Refusing to migrate production without: node scripts/migrate-production.js --yes');
  process.exit(1);
}

const back = path.join(__dirname, '..');
const databaseDir = path.join(back, 'database');

const exportedMigrators = (loaded) => Object.entries(loaded)
  .filter(([name, fn]) => typeof fn === 'function' && /^ensure|^remap/.test(name))
  .map(([name, fn]) => ({ name, fn }));

const applyTo = async (label, sequelize, migrators) => {
  for (const { name, fn } of migrators) {
    const log = (msg) => console.log(`  [${label}] ${msg}`);
    try {
      if (name.startsWith('remap')) await fn(log);
      else await fn(sequelize, log);
      console.log(`  [${label}] ${name} ok`);
    } catch (err) {
      console.error(`  [${label}] ${name} failed: ${err.message}`);
      throw err;
    }
  }
};

(async () => {
  const { sequelize, Hostel } = require('../models');
  const { getHostelConnection } = require('../services/hostelDatabase');
  await sequelize.authenticate();

  const files = fs.readdirSync(databaseDir)
    .filter((name) => name.startsWith('migrate-') && name.endsWith('.js'))
    .sort();
  const migrators = [];
  const cliOnly = [];
  for (const file of files) {
    const full = path.join(databaseDir, file);
    const source = fs.readFileSync(full, 'utf8');
    if (!source.includes('module.exports')) {
      cliOnly.push(file);
      continue;
    }
    const loaded = require(full);
    const fns = exportedMigrators(loaded);
    if (fns.length) migrators.push(...fns);
    else cliOnly.push(file);
  }

  const runCli = (file) => {
    const args = [path.join(databaseDir, file)];
    if (file === 'migrate-legacy-media.js') args.push('--apply');
    console.log(`Applying main script ${file}`);
    const result = spawnSync(process.execPath, args, { cwd: back, stdio: 'inherit', env: process.env });
    if (result.status !== 0) {
      throw new Error(`${file} exited ${result.status}`);
    }
  };

  if (cliOnly.includes('migrate-super-admin.js')) runCli('migrate-super-admin.js');

  console.log(`Applying ${migrators.length} schema functions to main`);
  await applyTo('main', sequelize, migrators);

  const branchMigrators = migrators.filter((item) => !item.name.startsWith('remap'));
  const hostels = await Hostel.findAll({
    attributes: ['id', 'database_name'],
    where: { database_name: { [require('sequelize').Op.ne]: null } },
  });
  for (const hostel of hostels) {
    if (!hostel.database_name) continue;
    console.log(`Applying ${branchMigrators.length} schema functions to ${hostel.database_name}`);
    const conn = await getHostelConnection(hostel.database_name);
    await applyTo(hostel.database_name, conn.sequelize, branchMigrators);
  }

  for (const file of cliOnly.filter((name) => name !== 'migrate-super-admin.js')) runCli(file);
  console.log('Migrations finished. Do NOT run npm run db:seed.');
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
