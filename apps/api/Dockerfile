FROM node:22-alpine AS base
WORKDIR /app
RUN apk add --no-cache openssl openssl-dev
COPY package.json tsconfig.json nest-cli.json ./
COPY prisma ./prisma
COPY src ./src
RUN npm install -g pnpm \
    && pnpm config set allow-build @prisma/client,@prisma/engines,prisma,@nestjs/core \
    && pnpm install --no-frozen-lockfile

# prisma generate only needs a non-empty URL to satisfy schema validation.
# The real DATABASE_URL is injected at runtime via Azure Container App secrets.
RUN DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" \
    DIRECT_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" \
    pnpm prisma:generate && pnpm build

EXPOSE ${PORT:-4000}
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
