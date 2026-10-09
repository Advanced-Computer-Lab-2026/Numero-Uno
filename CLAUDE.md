# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

### Frontend (client/)
- Install: `cd client && npm install`
- Develop: `cd client && npm run dev`
- Build: `cd client && npm run build`
- Lint: `cd client && npm run lint`
- Test: `cd client && npm run test`

### Backend (server/)
- Install: `cd server && npm install`
- Develop: `cd server && npm run dev`
- Start: `cd server && npm run start`
- Seed Database: `cd server && npm run seed`
- Test: `cd server && npm run test`

## Architecture

The project is a MERN (MongoDB, Express, React, Node.js) stack application for a University Scheduling System.

### Frontend (`/client`)
- Built with **React + Vite**.
- Uses a standard Vite project structure with source code in `src/`.

### Backend (`/server`)
The backend follows a layered architecture:
- `index.js` & `app.js`: Entry point and Express application configuration.
- `models/`: Mongoose schemas for MongoDB.
- `routes/`: API endpoint definitions.
- `controllers/`: Logic for handling requests and sending responses.
- `services/`: Business logic and database interaction layers.
- `middleware/`: Request interceptors (e.g., authentication, rate limiting).
- `data/`: Likely contains seed data or static configurations.
- `tests/`: Backend test suite using Jest and Supertest.

### Key Technologies
- **Database**: MongoDB Atlas (ODM: Mongoose).
- **Auth**: JWT for session management and bcryptjs for password hashing.
- **API**: RESTful API built with Express.
