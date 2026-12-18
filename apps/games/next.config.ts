import type { NextConfig } from "next";

const config: NextConfig = {
  // The engine ships prebuilt (dist); its Prisma client and adapter stay on the server.
  serverExternalPackages: ["@prisma/client", "@prisma/adapter-pg", "pg"],
};

export default config;
