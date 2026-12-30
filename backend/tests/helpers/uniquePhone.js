/**
 * A mobile number no other user in this test file has.
 * Never build one from Date.now(): the clock sometimes lands on a fixture's number (98765 00001-00006),
 * signup then answers "already registered", and the test fails at random.
 * The database is reset for every test file, so a counter is enough. Keep 97000xxxxx for this helper.
 */
let seq = 0;

const uniquePhone = () => {
  seq += 1;
  return `97000${String(seq).padStart(5, '0')}`;
};

module.exports = { uniquePhone };
