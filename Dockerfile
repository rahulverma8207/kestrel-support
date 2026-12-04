FROM node:22-bookworm-slim

WORKDIR /app

# better-sqlite3 may need native build tools when a prebuilt binary is unavailable.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm install --include=dev --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=10000
ENV DATA_DIR=/var/data
EXPOSE 10000

CMD ["npm", "run", "start"]
