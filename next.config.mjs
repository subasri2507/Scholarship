/** @type {import('next').NextConfig} */
export default {
  serverExternalPackages: ["@electric-sql/pglite"],
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
};
