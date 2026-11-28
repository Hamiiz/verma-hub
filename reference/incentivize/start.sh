#!/bin/bash
set -e

echo "Running database migrations..."
npx prisma db push

echo "Running init admin..."
npm run init-admin

echo "Starting app..."
npm run start
