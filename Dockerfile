FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY index.html schedule.js ./
COPY src src
COPY public public
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 DATA_DIR=/data
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY --from=build /app/dist dist
COPY server server
COPY schedule.js ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=4s --start-period=4s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "server/main.js"]
