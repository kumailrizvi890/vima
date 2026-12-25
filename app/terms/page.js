import { LegalPage } from "../legal";

export const metadata = { title: "Terms. vima", description: "Vima terms: accounts, credits, refunds, your content, and fair use." };

const sections = [
  ["The service", [
    "Vima routes your prompt to model providers and returns the result. Models, limits, and quality can change as providers change.",
    "Free use has daily limits. Paid plans, when live, add credits and higher limits. Nothing is charged until you choose a paid plan and confirm payment.",
  ]],
  ["Your account", [
    "Keep your sign in details safe. You are responsible for activity on your account.",
    "You must be old enough to agree to these terms in your country, or have a parent or guardian agree for you.",
  ]],
  ["Your content", [
    "You own the prompts and uploads you bring. To the extent the law allows, you own your generations and can use them, including for commercial work.",
    "You give Vima permission to store, process, and route your content only to run the service for you.",
    "Do not upload or generate content that breaks the law, harms others, or infringes someone else's rights. We can remove content and close accounts that do.",
  ]],
  ["Credits and refunds", [
    "Credits are spent when a generation runs. A failed generation that returns no result should not spend credits. If it does, contact us and we will restore them.",
    "Unused paid credits can be refunded within 14 days of purchase. Credits already spent on completed generations are not refundable. Subscriptions can be cancelled anytime and stay active until the end of the paid period.",
    "Credits have no cash value and cannot be transferred between accounts.",
  ]],
  ["Fair use", [
    "Do not abuse free limits, scrape the service, attack our systems, or resell access without permission. We can rate limit or suspend accounts that do.",
  ]],
  ["No guarantees", [
    "AI results can be wrong, odd, or lower quality than expected. Check results before you publish or rely on them.",
    "Vima is provided as is. To the extent the law allows, we are not liable for indirect losses from using the service. Nothing here limits rights you cannot waive by law.",
  ]],
  ["Changes and contact", [
    "We can update these terms. Big changes will be noted on this page with a new date. Continuing to use Vima means you accept the update.",
    "Questions: kumailrizvi890@gmail.com.",
  ]],
];

export default function TermsPage() {
  return <LegalPage title="Terms" updated="December 25, 2026" sections={sections} />;
}
