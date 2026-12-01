const FAQ = [
  [
    "What happens after 14 days?",
    "Choose a paid plan to continue creating, editing and selling. Your login, saved work, billing and existing paid-order handling stay available.",
  ],
  [
    "Do I need my own Stripe account?",
    "Yes. Connect Stripe and complete its account setup before accepting customer payments. Processing fees are charged separately.",
  ],
  [
    "Is my AI assistant included?",
    "You can connect supported assistants to your workspace. Your subscription to that assistant is separate.",
  ],
];

export function MerchantFaq() {
  return (
    <section className="ph-section ph-faq">
      <h2 className="ph-title">Good to know.</h2>
      <div>
        {FAQ.map(([question, answer]) => (
          <details key={question}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
