FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV NODE_ENV=development
EXPOSE 4321
# The API key is never baked into the image: it comes from the environment at run time.
CMD ["npx", "astro", "dev", "--host", "0.0.0.0", "--port", "4321"]
