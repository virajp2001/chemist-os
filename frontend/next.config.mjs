/** @type {import('next').NextConfig} */
const allowedDevOrigins = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://172.20.10.4:3000',
  'http://172.20.10.4:3001',
  'http://172.20.10.4'
];

const nextConfig = {
  reactStrictMode: true,
  allowedDevOrigins
};

export default nextConfig;
