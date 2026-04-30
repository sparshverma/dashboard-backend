FROM node:22-alpine AS base
WORKDIR /app
RUN apk add --no-cache openssl openssl-dev
COPY package.json tsconfig.json nest-cli.json ./
COPY prisma ./prisma
COPY src ./src
RUN npm install -g pnpm && pnpm install --no-frozen-lockfile
RUN pnpm prisma:generate && pnpm build

EXPOSE ${PORT:-4000}
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
