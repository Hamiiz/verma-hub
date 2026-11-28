const { PrismaClient } = require('@prisma/client');

// Single shared PrismaClient instance for the entire application.
// Importing new PrismaClient() in every service exhausts the connection pool.
const prisma = new PrismaClient();

module.exports = prisma;
