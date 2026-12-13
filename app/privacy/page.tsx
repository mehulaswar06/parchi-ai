import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy policy — Parchi",
  description: "How Parchi handles patient and prescription information in its doctor-supervised pilot.",
};

const UPDATED = "13 December 2026";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="font-display text-xl font-semibold text-teal-950">{title}</h2>
      <div className="mt-2 space-y-2 text-[15px] leading-relaxed text-teal-950/85">{children}</div>
    </section>
  );
}

/** Public privacy policy (linked from the WhatsApp Business app settings). Factual description of the pilot. */
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-12">
      <Link href="/" className="text-sm font-semibold text-emerald-700 hover:underline">← Parchi</Link>
      <h1 className="mt-4 font-display text-3xl font-semibold text-teal-950">Privacy policy</h1>
      <p className="mt-1 text-sm text-muted">Last updated {UPDATED}</p>

      <Section title="What Parchi is">
        <p>
          Parchi is a doctor-supervised prescription documentation aid for outpatient care. A doctor dictates or types a
          prescription, reviews and approves it, and Parchi gives the patient those approved instructions in their language
          by print, audio, an ordinary phone call or WhatsApp. Parchi does not diagnose, choose medicines or give medical advice.
        </p>
        <p>Parchi is currently in a pilot that uses synthetic (made-up) patient records for demonstration and testing.</p>
      </Section>

      <Section title="Information we handle">
        <ul className="list-disc space-y-1 pl-5">
          <li>Patient details entered by the clinic: name, age, sex, preferred language, phone number and contact consent.</li>
          <li>Prescriptions the doctor approves, and the patient instructions and audio generated from them.</li>
          <li>A 6-digit call code per patient, used to confirm the right person before instructions are played on a call.</li>
          <li>
            Call and message status (for example placed, answered, delivered or read) and the patient&apos;s explicit replies,
            such as &quot;taken&quot;, &quot;not taken&quot; or a request for help.
          </li>
        </ul>
        <p>
          We do not store recordings of phone calls. Key presses on calls are not stored. Patients&apos; WhatsApp messages and
          voice notes are read (voice notes are transcribed) only to understand the request, for example &quot;taken&quot;,
          &quot;help&quot; or a request to hear the prescription again. The message text, voice-note audio and transcript are
          not kept; only the resulting response is recorded for the doctor. Replies contain only the doctor-approved
          prescription or fixed messages, never new medical advice.
        </p>
      </Section>

      <Section title="How we use it">
        <p>
          Only to deliver the doctor-approved instructions and dose reminders to the patient, to let the patient ask for a
          repeat or for help, and to show the doctor the patient&apos;s responses and help requests. A delivered message or a
          connected call is never recorded as a dose taken.
        </p>
        <p>Patients are contacted only with recorded consent. Replying STOP on WhatsApp stops further messages, and patients can ask their clinic at any time to stop calls or messages.</p>
      </Section>

      <Section title="Service providers">
        <p>
          Parchi uses these providers to run the service: Twilio (phone calls), Meta WhatsApp Business Platform (WhatsApp
          messages), ElevenLabs (speech-to-text for dictation and patients&apos; voice notes, and voice audio), Google Gemini
          (drafting a structured prescription from the doctor&apos;s dictation, always reviewed by the doctor, and labelling
          what a patient&apos;s message asks for), Neon (database) and Google Cloud (hosting). They process
          information only to provide these functions.
        </p>
      </Section>

      <Section title="Retention and your choices">
        <p>
          Information is kept for as long as the clinic needs it for the patient&apos;s care in the pilot. A patient can ask
          their clinic to stop contact or to delete their information at any time.
        </p>
      </Section>

      <Section title="Contact">
        <p>For questions about this policy or your information, contact the clinic that gave you your Parchi call code.</p>
      </Section>
    </main>
  );
}
