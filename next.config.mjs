/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config) => {
    // pdf-parse imports a test PDF at module load time; stub it out so the
    // bundler does not fail trying to resolve the fixture file.
    config.resolve.alias['./test/unit/data/05-versions-space.pdf'] = false;
    return config;
  },
};

export default nextConfig;
