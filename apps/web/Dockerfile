FROM node:22-alpine
WORKDIR /app
COPY package.json tsconfig.json next.config.mjs next-env.d.ts ./
COPY src ./src
RUN npm install -g pnpm && pnpm install --no-frozen-lockfile
RUN pnpm build

EXPOSE 3000
CMD ["pnpm", "start"]
