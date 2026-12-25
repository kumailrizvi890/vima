import { LegalPage } from "../legal";

export const metadata = { title: "Privacy. vima", description: "What Vima collects, how prompts are routed to model providers, and how to delete your data." };

const sections = [
  ["What we collect", [
    "If you make an account, we collect your account email and sign in details handled by our auth provider.",
    "We collect the prompts you write, images you upload, and the generations you make, so your library can sync and your shots can be recreated or edited.",
    "We collect basic usage data, like which features you use and whether a generation worked, so we can fix problems and improve routing.",
  ]],
  ["How generation works", [
    "Vima is a middleman studio. Your prompt is routed to model providers that can make the result, for example image, video, voice, and director models. The provider receives your prompt and any image needed for that shot.",
    "Providers process that data under their own privacy policies. Do not put secrets, passwords, or private personal details in a prompt.",
    "API keys you paste in Backstage stay in your browser. Vima does not store them on our servers.",
  ]],
  ["What we do not do", [
    "We do not sell your data. We do not sell your prompts, generations, or email.",
    "We do not show your private library to other users. Work is only public if you choose to share it.",
  ]],
  ["Storage and deletion", [
    "Account and library data is stored with our database and hosting providers. Some generations also live in your browser storage on your device.",
    "To delete your account and data, email kumailrizvi890@gmail.com from your account email. We will confirm and delete what we control. Copies already processed by model providers follow their retention rules.",
  ]],
  ["Cookies", [
    "We use the storage needed to keep you signed in, remember settings, and keep your local library. We do not use ad tracking cookies.",
  ]],
  ["Changes and contact", [
    "If this policy changes in a big way, we will update this page and the date above.",
    "Questions: kumailrizvi890@gmail.com.",
  ]],
];

export default function PrivacyPage() {
  return <LegalPage title="Privacy" updated="December 25, 2026" sections={sections} />;
}
