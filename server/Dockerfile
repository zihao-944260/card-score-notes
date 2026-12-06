# 打牌记账 · Node 后端 Docker 镜像
# 构建：docker build -t card-score-notes-server .
# 运行：docker run -p 3000:3000 -e DATABASE_URL=... card-score-notes-server

FROM node:22-bookworm

WORKDIR /app

# 复制依赖清单先装（利用 Docker 缓存）
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile

# 复制源码
COPY dist/ dist/
COPY prisma/ prisma/

# Prisma 生成 client（构建期）
RUN yarn prisma generate

EXPOSE 3000

# 健康检查
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/api/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1))"

CMD ["node", "dist/index.js"]
