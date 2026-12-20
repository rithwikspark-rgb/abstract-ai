import type { Metadata } from 'next';
import Mark from '@/components/Mark';
export const metadata: Metadata = {
  title: 'Privacy | Abstract AI',
  description: 'How Abstract AI handles accounts, student profiles, conversations and documents.',
};

export default function Privacy() {
  return (
    <main className="privacy-page">
      <article>
        <a className="privacy-home" href="/">
          <Mark size={26} /> Abstract AI
        </a>
        <h1>Privacy at Abstract AI</h1>
        <p>
          Abstract AI is a college guidance demo for people aged 18 and over. Use example information.
          Keep private documents, identifiers, financial account numbers and contact details out of chat
          and the student questionnaire.
        </p>
        <h2>Your account</h2>
        <p>
          Sign in with Google or email before you use the advisor. This browser stores your Supabase
          sign-in session and a copy of your student profile. Your account name appears in your workspace
          and Student Profile. Earlier guest workspaces can be retained by linking a new Google account
          in the same browser. An existing account opens its own workspace.
        </p>
        <p>
          If you choose Google, Supabase receives your Google account identifier, email address and basic
          profile information, which may include your name and profile picture. We use these details to
          identify your account and restore access to your work. We request no Gmail or Drive access. The
          advisor’s profile prompt excludes your account name, email and picture.
        </p>
        <h2>Conversations and memory</h2>
        <p>
          Standard chats, answers, citations, attachment names and saved tools are stored in Supabase.
          Personalised mode can use your questionnaire, learned facts and recent chat summaries.
          Unpersonalized mode uses only the current conversation for guidance. New facts and summaries
          are saved only when automatic memory is enabled in Personalised mode.
        </p>
        <p>
          Temporary chat keeps its transcript in browser memory. Leaving it or reloading clears that
          conversation. The app still checks your sign-in and request limits and sends the conversation
          to Gemini. Temporary mode does not prevent Google from processing or retaining input.
        </p>
        <h2>AI, uploads and web search</h2>
        <p>
          Vercel runs the app and sends your questions, relevant context, and current attachments or
          extracted text to Google’s Gemini API. This demo uses a free tier. Google may retain, review
          and use content to improve its products. Review{' '}
          <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer">
            Google’s Gemini data terms
          </a>{' '}
          before submitting content.
        </p>
        <p>
          The app does not save original attachment files to chat history. Your messages, the model’s
          explanation and learned details can contain information from those files. Camera photos are
          sent only when you submit a message. Voice input may use your browser’s speech recognition
          service.
        </p>
        <p>
          Search can send search queries to Google. The server can also retrieve public university pages
          directly. Opening a citation takes you to that publisher’s website. Hosting and authentication
          providers may process network and usage records. The app uses short-lived request counters to
          manage traffic.
        </p>
        <h2>Your controls</h2>
        <ul>
          <li>
            Open <strong>Profile settings</strong> to change or remove questionnaire details. Use{' '}
            <strong>Memory &amp; auto-personalisation</strong> to disable automatic updates, edit facts
            or clear all memories.
          </li>
          <li>
            Delete conversations from the sidebar and estimates or comparisons from{' '}
            <strong>Saved tools</strong>. Chat history, profile fields and saved memories have separate
            controls. Stored records remain until removed from the workspace or the project is retired.
          </li>
          <li>
            Sign out from the Account tab on shared devices. You can remove Google access under{' '}
            <a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer">
              your Google connections
            </a>
            . Revoking access leaves stored workspace data in place.
          </li>
        </ul>
        <h2>Contact</h2>
        <p>
          For help with a linked account or a data removal request, use the support address on the Google
          consent screen. Do not post account details in public issues. You can also{' '}
          <a
            href="https://github.com/rithwikspark-rgb/abstract-ai"
            target="_blank"
            rel="noopener noreferrer"
          >
            inspect the application source
          </a>
          .
        </p>
        <a href="/" className="privacy-return">
          Return to Abstract AI
        </a>
      </article>
    </main>
  );
}
