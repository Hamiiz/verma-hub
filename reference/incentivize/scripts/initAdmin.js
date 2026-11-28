require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

async function initAdmin() {
   
  if (!process.env.INITIAL_ADMIN_IDS) {
    console.error('❌ ERROR: INITIAL_ADMIN_IDS environment variable is not set');
    console.log('Please add your Telegram ID to INITIAL_ADMIN_IDS in .env file');
    process.exit(1);
  }

  const initialAdminIds = process.env.INITIAL_ADMIN_IDS.split(',').filter(id => id.trim() !== '');
  
  if (initialAdminIds.length === 0) {
    console.error('❌ ERROR: No valid admin IDs found in INITIAL_ADMIN_IDS');
    process.exit(1);
  }

  try {
    console.log('🔄 Setting up initial admins...');
    
    for (const telegramId of initialAdminIds) {
      await prisma.admin.upsert({
        where: { telegramId },
        update: { 
          isActive: true,
          name: `Admin-${telegramId}`
        },
        create: {
          telegramId,
          name: `Admin-${telegramId}`,
          isActive: true
        }
      });
      console.log(`✅ Admin ${telegramId} added/updated`);
    }

    console.log('🎉 Initial admin setup completed successfully!');
    console.log(`📋 Total admins: ${initialAdminIds.length}`);
    console.log('⚠️  Remove INITIAL_ADMIN_IDS from .env for security');
    
  } catch (error) {
    console.error('❌ Failed to setup admins:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

initAdmin();