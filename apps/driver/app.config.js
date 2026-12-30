const base = require("./app.json").expo;

module.exports = ({ config }) => ({
  ...config,
  ...base,
  android: {
    ...base.android,
    config: {
      ...base.android.config,
      googleMaps: {
        ...base.android.config?.googleMaps,
        apiKey: process.env.GOOGLE_MAPS_API_KEY || base.android.config?.googleMaps?.apiKey || "",
      },
    },
  },
});
