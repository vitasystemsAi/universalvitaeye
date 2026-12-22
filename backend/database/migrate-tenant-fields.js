require('dotenv').config();

const STATEMENTS = [
  `ALTER TABLE tenants ADD COLUMN full_name VARCHAR(255) NULL AFTER employee_id`,
  `ALTER TABLE tenants ADD COLUMN date_of_birth DATE NULL AFTER photo`,
  `ALTER TABLE tenants ADD COLUMN gender ENUM('male','female','other') NULL AFTER date_of_birth`,
  `ALTER TABLE tenants ADD COLUMN nationality VARCHAR(100) DEFAULT 'Indian' AFTER blood_group`,
  `ALTER TABLE tenants ADD COLUMN marital_status ENUM('single','married','divorced','widowed','other') NULL AFTER nationality`,
  `ALTER TABLE tenants ADD COLUMN alternate_phone VARCHAR(20) NULL AFTER marital_status`,
  `ALTER TABLE tenants ADD COLUMN permanent_address TEXT NULL AFTER alternate_phone`,
  `ALTER TABLE tenants ADD COLUMN current_address TEXT NULL AFTER permanent_address`,
  `ALTER TABLE tenants ADD COLUMN same_as_permanent TINYINT(1) DEFAULT 1 AFTER current_address`,
  `ALTER TABLE tenants ADD COLUMN voter_id VARCHAR(30) NULL AFTER driving_license`,
  `ALTER TABLE tenants ADD COLUMN emergency_contact_alternate VARCHAR(20) NULL AFTER emergency_contact_relation`,
  `ALTER TABLE tenants ADD COLUMN emergency_contact_address TEXT NULL AFTER emergency_contact_alternate`,
  `ALTER TABLE tenants ADD COLUMN guardian_email VARCHAR(255) NULL AFTER guardian_phone`,
  `ALTER TABLE tenants ADD COLUMN guardian_occupation VARCHAR(100) NULL AFTER guardian_email`,
  `ALTER TABLE tenants ADD COLUMN is_student TINYINT(1) DEFAULT 0 AFTER guardian_address`,
  `ALTER TABLE tenant_documents ADD COLUMN id_number VARCHAR(100) NULL AFTER title`,
  `ALTER TABLE tenant_documents ADD COLUMN back_file_path VARCHAR(500) NULL AFTER file_path`,
  `ALTER TABLE tenant_documents ADD COLUMN expiry_date DATE NULL AFTER back_file_path`,
  `ALTER TABLE tenant_documents MODIFY COLUMN document_type ENUM('aadhar','pan','passport','driving_license','voter_id','rent_agreement','other') NOT NULL`,
];

const ensureTenantFieldsSchema = async (db, log = console.log) => {
  for (const sql of STATEMENTS) {
    try {
      await db.query(sql);
      log(`OK: ${sql.slice(0, 80)}`);
    } catch (err) {
      const message = String(err.message);
      if (/Duplicate column|already exists|doesn't exist/i.test(message)) {
        log(`Skip: ${sql.slice(0, 60)}`);
      } else {
        log(`Warn: ${message}`);
      }
    }
  }
};

if (require.main === module) {
  const { sequelize } = require('../models');
  ensureTenantFieldsSchema(sequelize)
    .then(() => {
      console.log('Tenant form fields migration done');
      process.exit(0);
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { ensureTenantFieldsSchema };
