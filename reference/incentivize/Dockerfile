FROM node:20-bullseye

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY . .

# Safe: generate Prisma client (no DB needed)
RUN npx prisma generate

EXPOSE 1000

CMD ["npm", "run", "start"]
