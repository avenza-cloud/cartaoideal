import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  redirects() {
    return [
      {
        // Same card, registered twice.
        source: "/cartoes/itau-pao-de-acucar-black",
        destination: "/cartoes/pao-pao-de-acucar-mastercard-black-636eb90941",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
