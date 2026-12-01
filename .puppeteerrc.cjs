// Keep Puppeteer's Chrome inside node_modules so Netlify's build cache keeps it.
const { join } = require("path");
module.exports = { cacheDirectory: join(__dirname, "node_modules", ".puppeteer-cache") };
