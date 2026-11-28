FROM apify/actor-node-playwright-chrome:22

# Keep the Playwright version that matches the browsers already in the image.
COPY --chown=myuser package.json ./
RUN PW=$(node -p "require('playwright/package.json').version") \
 && npm pkg set dependencies.playwright="$PW" \
 && npm install --omit=dev --omit=optional --no-audit --no-fund \
 && node -p "'playwright ' + require('playwright/package.json').version"

COPY --chown=myuser src ./src

# Node strips the TypeScript at runtime -- no build step, nothing to break.
CMD ["node", "--experimental-strip-types", "src/main.ts"]
