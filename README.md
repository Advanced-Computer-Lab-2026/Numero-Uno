# University Scheduling System

A MERN-based University Scheduling System developed as part of the ACL course project.

## Technologies

- Frontend: React + Vite
- Backend: Node.js + Express
- Database: MongoDB Atlas
- ODM: Mongoose
- Authentication: JWT
- Password Hashing: bcrypt
- API Testing: Postman

---
use this in your .env : 

PORT=5000
MONGO_URI=mongodb://abdallahh2005q_db_user:AdvancedComputerLab@ac-npbknv5-shard-00-00.70ebq4p.mongodb.net:27017,ac-npbknv5-shard-00-01.70ebq4p.mongodb.net:27017,ac-npbknv5-shard-00-02.70ebq4p.mongodb.net:27017/university_scheduling_system?ssl=true&replicaSet=atlas-pz60h2-shard-0&authSource=admin&appName=UniversitySchedule

---
## Project Structure

```text
Numero-Uno-main/
│
├── client/                 # React frontend
│
├── server/                 # Node.js + Express backend
│   ├── controllers/
│   ├── models/
│   ├── routes/
│   ├── services/
│   ├── middleware/
│   ├── data/
│   ├── tests/
│   ├── .env.example
│   ├── index.js
│   ├── app.js
│   ├── seed.js
│   └── package.json
│
├── README.md
└── .gitignore