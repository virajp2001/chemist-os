# Monorepo: Next.js frontend + Node/Fastify backend + Prisma + PostgreSQL

## Frontend
- Location: frontend/
- Run: npm install && npm run dev

## Backend
- Location: backend/
- Run: npm install
- Generate Prisma client: npm run prisma:generate
- Migrate (dev): npm run prisma:migrate
- Start dev server: npm run dev

## Environment
- Copy backend/.env.example to backend/.env and update DATABASE_URL
- Set `JWT_SECRET` and optional `JWT_EXPIRES_IN` in backend `.env`
- Copy frontend/.env.example to frontend/.env and set NEXTAUTH_SECRET

## API Roles
- API base: `http://localhost:3001/api/v1`
- Auth: `Authorization: Bearer <accessToken>`
- Access token is returned by `POST /auth/login`
- Role and actor are derived from JWT claims (`role`, `sub`)

## Implemented Backend Modules
- `POST /auth/login`
- `GET/POST/PATCH /users`
- `GET/POST /medicines`, `GET /medicines/low-stock`, `GET /medicines/near-expiry`, `GET /medicines/substitute/:medicineId`, `POST /medicines/adjust-stock`
- `GET /alerts`, `POST /alerts/refresh`, `PATCH /alerts/:id/read`
- `GET/POST /sales`
- `GET/POST /payments`
- `GET/POST /returns`
- `GET/POST/PUT /customers`, `GET /customers/:id/history`
- `GET/POST /prescriptions`
- `GET/POST/PUT /suppliers`
- `GET/POST /purchase-orders`, `POST /purchase-orders/:id/receive`
- `GET /dashboard/summary`
- `GET /reports/sales`, `/reports/purchases`, `/reports/profit-loss`, `/reports/expiry`, `/reports/stock`, `/reports/top-selling`, `/reports/gst`, `/reports/customers`, `/reports/user-activity`
- `GET/PUT /settings`
- `GET/POST /expenses`
