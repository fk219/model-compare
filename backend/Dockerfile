FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.ts tsconfig.json ./
COPY src ./src

ENV PORT=3000
EXPOSE 3000

CMD ["node_modules/.bin/tsx", "server.ts"]
