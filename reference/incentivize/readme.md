# 📊 Telegram Incentivize


---

## Table of Contents

1. [System Overview](#system-overview)
2. [Architecture](#architecture)
3. [Quick Start](#quick-start)
4. [User Guide](#user-guide)
5. [Administrator Guide](#administrator-guide)
6. [Technical Setup](#technical-setup)
7. [File Structure](#file-structure)
8. [Troubleshooting](#troubleshooting)

---

## System Overview

### What is the Telegram Incentive Bot?
A secure, efficient system for managing and distributing employee incentive data through Telegram. Provides real-time access to incentive information, historical tracking, and automated notifications.

### Key Features
| Feature | Description | Access |
|---------|-------------|--------|
|  **Real-time Incentive Checking** | View latest available incentive | All Users |
|  **6-Month Historical Data** | Incentive history with totals | All Users |
|  **Secure Account Linking** | Bind Telegram to employee record | All Users |
|  **Excel-based Data Management** | Upload and process incentive data via Bot or Web Dashboard | Admin Only |
|  **Web Dashboard** | Full web control panel with real-time stats, dark mode, and user management | Admin Only |
|  **User & Incentive Deletion** | Delete employee record with cascading incentive removal on Web Dashboard | Admin Only |
|  **Duplicate Management & Merge**| Search, detect, and merge duplicate employee records | Admin Only |
|  **Automated Notifications** | Alerts when new data is available | All Users |
|  **Comprehensive Reporting** | Monthly, Total, User Linking, Top Earners, Inactive Users, and Recent Updates | Admin Only |
|  **Admin Management** | User and system administrator management | Admin Only |

---

## Architecture

### Modular Structure
```
src/
├── index.js                 # Main entry point
├── bot/
│   ├── bot.js              # Bot initialization & dependencies
│   ├── commands/
│   │   ├── userCommands.js     # User-facing commands
│   │   ├── adminCommands.js    # Admin management commands
│   │   ├── uploadHandler.js    # File upload processing
│   │   ├── reportCallbacks.js  # Inline keyboard handlers
│   │   └── notificationCommands.js # Notification management
│   └── middleware/
│       └── adminCheck.js       # Admin verification
├── services/
│   ├── incentiveService.js     # Incentive data operations
│   ├── authService.js          # Authentication & linking
│   ├── userService.js          # User management
│   ├── excelService.js         # Excel file processing
│   └── notificationService.js  # Notification system
└── uploads/                    # Temporary file storage
```

### Data Flow
1. **Excel Upload** → `uploadHandler.js` → `excelService.js` → Database
2. **User Commands** → `userCommands.js` → `incentiveService.js` → Response
3. **Admin Commands** → `adminCommands.js` → Various Services → Response
4. **Callbacks** → `reportCallbacks.js` → Report Generation → Response

---

## Quick Start

### For Employees
1. **Find the bot** in Telegram
2. **Send** `/start`
3. **Link account** with `/link`
4. **Check incentives** with `/current` and `/history`

### For Administrators
1. **Ensure admin access** (contact system admin)
2. **Upload data** with `/upload`
3. **Generate reports** with `/report`
4. **Manage system** with `/admin` commands

---

## User Guide

### Account Setup

#### 1. Start the Bot
```telegram
/start
```
*Welcome message with available commands*

#### 2. Link Your Account
```telegram
/link
```
Then provide your **Name ID** when prompted.

#### Name ID Format
**FirstName + FatherInitial + GrandFatherName**

**Examples:**
- Abebe Debebe Bekele → **ABEBEDBEKELE**
- Helen Teshome Girma → **HELENTGIRMA**
- Michael John Smith → **MICHAELJSMITH**

### Regular Commands

#### Check Latest Incentive
```telegram
/current
```
*Shows your most recent incentive regardless of current month*

**Response:**
```
💰 Your Latest Incentive (2024-01):
Amount: ETB1,500.00
```

#### View Incentive History
```telegram
/history
```
*Shows last 6 months of incentive data*

**Response:**
```
📊 Your Incentive History (Last 6 Months):

2024-01: ETB1,500.00
2023-12: ETB1,450.00
2023-11: ETB1,600.00
2023-10: ETB1,350.00
2023-09: ETB1,550.00
2023-08: ETB1,400.00

💰 Total: ETB8,850.00
```

### Notifications
When new incentive data is uploaded, you'll receive:
```
🎉 Good news! Your incentive for 2024-01 has been updated and is now available for viewing. Use /current to check your latest incentive!
```

---

## Administrator Guide

### Admin Commands Overview

| Command | Description | Usage |
|---------|-------------|--------|
| `/upload` | Process Excel incentive file | `/upload` + attach file |
| `/report` | Generate various reports (Monthly, Total, Linking, Top Earners, Inactive, Recent) | `/report` → select type |
| `/recent` | View last 10 incentive updates | `/recent` |
| `/duplicates` | Find and merge duplicate employee records | `/duplicates` |
| `/cleanup` | Preview or archive inactive users (2+ months inactive) | `/cleanup preview` / `/cleanup run` |
| `/unlink` | Unlink user account | `/unlink NAMEID` |
| `/notifications` | View notification history | `/notifications` |
| `/admin add` | Add new admin | `/admin add @username` or `/admin add ID` |
| `/admin remove` | Remove admin | `/admin remove ID` |
| `/admin list` | List all admins | `/admin list` |
| `/admin help` | Show admin help | `/admin help` |

### Data Management

#### Uploading Incentive Data
1. **Prepare Excel file** with required format
2. **Send** `/upload`
3. **Attach Excel file**
4. **Wait for processing confirmation**

**Excel Format Required:**
| Column | Format | Example |
|--------|--------|---------|
| **FullName** | FirstName FatherName GrandFatherName | `Abebe Debebe Bekele` |
| **Month** | YYYY-MM | `2024-01` |
| **Amount** | Number | `1500.00` |

**Sample Data:**
```excel
FullName,Month,Amount
Abebe Debebe Bekele,2024-01,1500.00
Helen Teshome Girma,2024-01,1800.50
Michael John Smith,2024-01,1200.75
```

#### Processing Results
```
✅ File processed successfully!

Month: 2024-01
Records processed: 45
Affected users: 45
New users created: 3
Errors: 0

📢 Notifications sent: 45/45
```

### Reporting System

#### Generate Reports
```telegram
/report
```
*Shows inline keyboard with report options*

**Available Reports:**
1. **Monthly Report** - Incentive totals and employee averages by month
2. **Total Incentives** - Overall statistics and grand totals
3. **User Linking Status** - Account linkage overview (with Markdown entity escaping)
4. **Top Earners** - Ranked all-time highest incentive earners
5. **Inactive Users** - List of users who received no incentive in the latest data month
6. **Recent Updates** - Last 10 incentive records added to the system

**Sample Monthly Report:**
```
📊 Monthly Incentive Report:

2024-01: ETB67,500.00 (45 employees)
2023-12: ETB65,200.00 (44 employees)
2023-11: ETB68,150.00 (45 employees)
```

### User Management

#### Unlink User Accounts
```telegram
/unlink ABEBEDBEKELE
```
*Response:*
```
✅ Account "ABEBEDBEKELE" unlinked successfully
```

#### View Linking Status
Use the **User Linking Status** report from `/report` command.

### Admin Management

#### Add New Admin
```telegram
/admin add @john_doe
```
*Requirements:*
- User must have started the bot
- User must be in a shared group with the bot
- Username must be correct

#### Remove Admin
```telegram
/admin remove @john_doe
```
*Note: Cannot remove yourself*

#### List All Admins
```telegram
/admin list
```
*Response:*
```
👑 Active Administrators:

• John (@john_doe)
  🆔 ID: 123456789
  📅 Since: 2024-01-15

• Sarah (@sarah_smith) 
  🆔 ID: 987654321
  📅 Since: 2024-01-16

Total: 2 admin(s)
```

#### System Status
```telegram
/admin status
```
*Response:*
```
📊 System Status

👥 Total Users: 45
🔗 Linked Accounts: 38
💰 Incentive Records: 120
👑 Active Admins: 2
📢 Notifications Sent: 15

🆔 Your ID: 123456789
```

### Notification Management

#### View Notification History
```telegram
/notifications
```
*Shows recent notification activities*

**Response:**
```
📢 Recent Notifications:

1. 2024-01 - 2024-01-15 14:30 (Admin: 123456789)
2. 2023-12 - 2023-12-15 10:15 (Admin: 123456789)
3. 2023-11 - 2023-11-15 09:45 (Admin: 987654321)

Total: 3 notification(s)
```

---

## Technical Setup

### Prerequisites
- Node.js 16.0 or higher
- PostgreSQL 12.0 or higher
- Telegram Bot Token from [@BotFather](https://t.me/BotFather)

### Installation

#### 1. Environment Setup
```bash
# Clone and install
git clone <repository-url>
cd incentive-bot
npm install

# Configure environment
cp .env.example .env
```

#### 2. Environment Configuration
Edit `.env` file:
```env
# Telegram Bot Configuration
BOT_TOKEN=your_telegram_bot_token_here

# Database Configuration
DATABASE_URL="postgresql://username:password@localhost:5432/incentive_bot"

# Initial Admin Setup (remove after first run)
INITIAL_ADMIN_IDS=123456789
```

#### 3. Database Setup
```bash
# Generate Prisma client
npx prisma generate

# Create database tables
npx prisma db push

# Initialize admin users (run once)
npm run init-admin
```

#### 4. Start Application
```bash
# Production
npm start

# Development
npm run dev
```

### Bot Configuration
Set bot commands via [@BotFather](https://t.me/BotFather):
```
start - Welcome message
current - Check current incentive
history - View 6-month history  
link - Link your account
upload - Upload incentive file (Admin)
report - Generate reports (Admin)
unlink - Unlink account (Admin)
notifications - Notification history (Admin)
admin - Admin management (Admin)
```

---

## File Structure

### Core Files
- `src/index.js` - Application entry point
- `src/bot/bot.js` - Bot initialization and dependency management

### Command Handlers
- `src/bot/commands/userCommands.js` - `/start`, `/current`, `/history`, `/link`
- `src/bot/commands/adminCommands.js` - `/upload`, `/report`, `/admin` commands
- `src/bot/commands/uploadHandler.js` - Excel file processing
- `src/bot/commands/reportCallbacks.js` - Inline keyboard handlers
- `src/bot/commands/notificationCommands.js` - `/notifications` command

### Services
- `src/services/incentiveService.js` - Incentive data operations
- `src/services/authService.js` - User authentication and linking
- `src/services/userService.js` - User management
- `src/services/excelService.js` - Excel file processing
- `src/services/notificationService.js` - Notification system

---

## Troubleshooting

### Common Issues

#### Account Linking Issues
**Problem:** "Error linking account"
- ✅ Verify Name ID format (FirstName+FatherInitial+GrandFatherName)
- ✅ Check for typos in Name ID
- ✅ Contact admin to verify employee record exists

#### Incentive Data Issues
**Problem:** "No incentive data found"
- ✅ Ensure account is linked (`/link`)
- ✅ Check if data has been uploaded for relevant months
- ✅ Contact admin for data verification

#### Admin Access Issues
**Problem:** "Access denied. Admin privileges required"
- ✅ Verify your Telegram ID is in admin list
- ✅ Contact system administrator
- ✅ Use `/admin status` to check your access

#### File Upload Issues
**Problem:** "Error processing file"
- ✅ Verify Excel file format (3 columns: FullName, Month, Amount)
- ✅ Check for duplicate records
- ✅ Ensure all required columns are present
- ✅ Remove special characters or formulas

### Error Messages Reference

| Error Message | Cause | Resolution |
|---------------|-------|------------|
| "NOT_LINKED" | Account not connected | Use `/link` to connect account |
| "User not found" | Invalid Name ID | Verify Name ID with admin |
| "Already linked" | Account already connected | Contact admin to unlink |
| "EFATAL" | Network error | Bot will auto-retry |

### Best Practices

#### For Employees
- 🔒 Keep your Name ID confidential
- 📱 Use the bot in private chats
- 🔔 Ensure notifications are enabled
- 📊 Regularly check your incentive history

#### For Administrators
- 📁 Verify Excel format before upload
- 👥 Communicate Name ID format clearly
- 🔄 Process files at consistent intervals
- 📋 Maintain backup of uploaded files
- 👀 Monitor system status regularly

---

## Support & Maintenance

### Regular Tasks
| Task | Frequency | Responsibility |
|------|-----------|----------------|
| Data uploads | Monthly | Finance Team |
| System monitoring | Weekly | IT Team |
| User support | As needed | HR Team |
| Database backups | Daily | System Admin |

### Contact Information
- **Technical Support**: IT Department
- **Admin Support**: HR Department  
- **Data Issues**: Finance Department
- **Account Problems**: Immediate Supervisor

### Version Information
- **Current Version**: 2.1 (Web Dashboard + Enhanced Reporting & Duplicate Management)
- **Last Updated**: August 2026
- **Supported Platforms**: Telegram Mobile/Desktop & Web Admin Dashboard

---

## Quick Reference

### Employee Cheat Sheet
```
/start    - Get started
/link     - Connect account  
/current  - Latest incentive
/history  - 6-month history
```

### Administrator Cheat Sheet
```
/upload       - Add incentive data (preview & auto-match)
/report       - Select reports (Monthly, Total, Linking, Top Earners, Inactive, Recent)
/recent       - View latest incentive updates feed
/duplicates   - Detect & merge duplicate user records
/cleanup      - Preview or prune/archive inactive users
/unlink ID    - Remove Telegram link from account
/notifications - View message notification history
/admin add    - Add admin (by ID or @username)
/admin remove - Remove admin (by ID)
/admin list   - List active admins
/admin help   - Admin help guide
```

### File Format Quick Reference
```
FullName,Month,Amount
Abebe Debebe Bekele,2024-01,1500.00
```


