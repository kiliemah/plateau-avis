FROM node:24-alpine

WORKDIR /app

ENV NODE_ENV=production

COPY package.json ./
COPY src ./src
COPY public ./public

RUN apk add --no-cache su-exec \
    && mkdir -p /data \
    && chown -R node:node /app /data

EXPOSE 3000

# Un volume Railway est monté en root : on rend /data inscriptible par l'utilisateur node, puis on lui passe la main.
CMD ["sh", "-c", "chown -R node:node /data 2>/dev/null || true; exec su-exec node:node node src/server.js"]
