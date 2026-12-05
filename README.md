# BookMate — הספרייה האישית והמלצות AI

אפליקציית Web (PWA) בעברית לניהול ספריית הספרים האישית שלך ושל אשתך, עם דירוג 1–10 והמלצות AI (Gemini) מותאמות לטעם האישי הכוללות אימות זמינות אוטומטי מול **"עברית"** ו**"ליבי" (בית אריאלה — תל אביב)**.

## תשתית (100% חינמית)
- **Frontend & API:** Next.js על Vercel (Hobby)
- **Auth & Database:** Firebase Auth (Google Sign-In) + Cloud Firestore (Spark, אזור `me-west1` תל אביב)
- **AI Engine:** Google Gemini API (`@google/genai`) + Google Search Grounding לאימות מול `e-vrit.co.il`
- **Libby Live Catalog:** בדיקה חיה מול קטלוג OverDrive של ספריות תל אביב / בית אריאלה (`telaviv`)

## הגדרה אחרונה להפעלת המלצות AI
הוסיפו מפתח חינמי מ-[Google AI Studio](https://aistudio.google.com/apikey) כמשתנה סביבה `GEMINI_API_KEY`:
- לוקאלית: בקובץ `.env.local`
- ב-Vercel: `vercel env add GEMINI_API_KEY --environment production --value "<KEY>" --yes` ולאחר מכן `vercel deploy --prod --yes`

## התקנה על הטלפון (PWA)
- **אייפון (Safari):** שתף ← **הוסף למסך הבית**
- **אנדרואיד (Chrome):** תפריט ← **התקן אפליקציה**
