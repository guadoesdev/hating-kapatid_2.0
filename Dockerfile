FROM node:22-slim
RUN apt-get update && apt-get install -y ca-certificates imagemagick && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci
RUN node -e "import('@llamaindex/liteparse').then(m=>m.models.pull('ocria-nano'))"
COPY . .
RUN npm run build
ENV NODE_ENV=production
CMD ["npm","start"]
