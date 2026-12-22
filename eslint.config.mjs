import nextVitals from "eslint-config-next/core-web-vitals";

const config = [...nextVitals, { ignores: [".next/**", ".next-verify/**", "node_modules/**"] }];
export default config;
