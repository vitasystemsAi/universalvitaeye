# Test environment

A separate copy of VitaStay for testing. You can add, change and delete anything here. It has its own database on this
computer and does not use the live database, the live VITA EYE, SMS or email. Online payments are pretend.

## Start and stop

Run from the `universalvitaeye` folder:

```
node test-env/start.js           # start, keeping the data from last time
node test-env/start.js --reset   # start again with fresh test data
```

Open http://localhost:3101. Press `Ctrl+C` in the same terminal to stop everything.

It can run beside the normal localhost (3001 and 5001). Website changes show straight away. After a change in `backend/`,
stop it and start it again.

It needs MySQL installed on this computer and `npm install` already done in `backend` and `frontend`.

## Logins

Every password is `Test@12345`. These accounts exist only in the test database.

| Role | Email | Notes |
| --- | --- | --- |
| Super admin | superadmin@vitastay.test | |
| Owner | owner@vitastay.test | Main Test PG, Gold plan |
| Second owner | owner2@vitastay.test | Second Owner Test PG, to check that owners cannot see each other |
| Supervisor | supervisor@vitastay.test | Main Test PG |
| Staff | staff@vitastay.test | Main Test PG |
| Tenant | tenant@vitastay.test | Main Test PG |
| Second tenant | tenant2@vitastay.test | Second Owner Test PG |
| Guest | guest@vitastay.test | Sign in at http://localhost:3101/account/login |

Ten sign-ins are allowed every 15 minutes. Restart the test environment to clear that limit.

## Where things are

| | Address |
| --- | --- |
| Website | http://localhost:3101 |
| API | http://localhost:5101 |
| Database | 127.0.0.1:3317, files in `test-env/data` (not saved to git) |

The two test PGs share one database. A PG that the super admin registers gets its own database, as real PGs do, so
register one when you want to test that case.

VITA EYE is switched off here, so its pages show "Not connected".
