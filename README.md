# OrderWise Assistant

Full-stack order tracking, admin fulfillment console, real-time notification system, and AI Order Status Assistant built on React, TypeScript, Express, Firebase Auth/Firestore, and the Google Gemini API.

## Technologies Used
- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Vite
- **Backend:** Express.js (`server.ts`) with Firebase Admin ID token verification (`firebase-admin`)
- **Database & Auth:** Firebase Authentication & Cloud Firestore (`firestore.rules`, `firebase-blueprint.json`)
- **AI Assistant:** Google GenAI SDK (`@google/genai`) using `gemini-4-hydrogen` via the Interactions API with server-side function calling against live Firestore records

## Features Implemented
- **Authentication & RBAC:** Google Sign-In, Email/Password sign-up & sign-in, password reset emails, email verification enforcement, and role-based admin access (`admins` collection + bootstrapped admin).
- **Customer Dashboard:** Live KPI overview, current order spotlight with 5-stage tracking timeline, searchable/filterable order history, order placement modal, self-service cancellation while `confirmed`, and editable customer profile.
- **AI Order Status Assistant:** Server-side Gemini chatbot that verifies the user's Firebase ID token and executes scoped Firestore queries via the Firestore REST API so customers only query their own orders.
- **Admin Dashboard:** Admin-only fulfillment console with gross volume/fulfillment stats, search/status filtering, order & delivery status updates with automatic customer notification dispatch, and customer directory with admin role management.
- **Notification System:** In-app notification center with order lifecycle alerts (`confirmed`, `processing`, `shipped`, `out_for_delivery`, `delivered`, `cancelled`), unread badge count, read/unread toggle, mark-all-read, and delete.

## Pending External Configuration
1. **Email/Password Sign-In Provider (Optional if using Google Sign-In):**
   - Automated provisioning enables Google Sign-In by default. To allow Email/Password sign-up, login, and password resets, open the [Firebase Console](https://console.firebase.google.com/) for your project -> **Authentication** -> **Sign-in method** -> enable **Email/Password**.
2. **Gemini API Key:**
   - Ensure `GEMINI_API_KEY` is configured in your environment / AI Studio **Settings > Secrets** panel so `/api/assistant/chat` can reach Gemini.

## Running Locally
```bash
npm install
npm run dev
```

For production build & start:
```bash
npm run build
npm start
```
