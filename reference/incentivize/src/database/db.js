require('dotenv').config();
const { PrismaNeon } = require('@prisma/adapter-neon');
const { neonConfig } = require( '@neondatabase/serverless');
const { PrismaClient } = require('@prisma/client');
const  ws = require('ws');
neonConfig.webSocketConstructor = ws;
const prisma = global.prisma || new PrismaClient({ adapter });

const connectionString = `${process.env.DATABASE_URL}`;
const adapter = new PrismaNeon({ connectionString });

if (process.env.NODE_ENV === 'development') global.prisma = prisma;


module.exports = prisma;