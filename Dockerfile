FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/api/package.json services/api/
COPY services/payment/package.json services/payment/
COPY services/notification/package.json services/notification/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY . .
CMD ["npm","run","start","-w","@cinema/api"]
