const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL must be set');
}
const pool = new Pool({ connectionString: databaseUrl });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const argv = process.argv.slice(2);
if (argv.length < 2) {
  console.log('Usage: node addUser.js <username> <password> [role] [email]');
  process.exit(1);
}
const [username, password, role = 'CASHIER', email] = argv;

(async () => {
  try {
    const existing = await prisma.user.findUnique({ where: { username } });
    if (existing) {
      console.log('User already exists:', existing.username);
      return;
    }
    const hashed = await bcrypt.hash(password, 10);
    const created = await prisma.user.create({
      data: { username, password: hashed, role, email, isActive: true },
      select: { id: true, username: true, role: true, email: true }
    });
    console.log('Created user:', created);
  } catch (e) {
    console.error(e);
  } finally {
    await prisma.$disconnect();
  }
})();
