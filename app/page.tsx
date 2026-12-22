import Link from "next/link";

const highlights = [
  {
    number: "01",
    title: "Your preferences come first",
    copy: "Menus and recommendations are filtered by your saved city, diet, and allergens.",
  },
  {
    number: "02",
    title: "Clear before checkout",
    copy: "See trusted catalog prices, restaurant subtotals, and an estimated delivery time.",
  },
  {
    number: "03",
    title: "Nothing is ordered for real",
    copy: "This is a safe simulation. Every checkout needs your separate, explicit approval.",
  },
];

export default function Home() {
  return (
    <div className="content-width home-page">
      <section className="hero">
        <p className="eyebrow"><span className="status-dot" /> A thoughtful way to decide</p>
        <h1>Good food, picked <span>your way.</span></h1>
        <p className="hero-copy">
          Tell Twiggy Genie what sounds good. Your saved food preferences guide every suggestion,
          while you stay in control of every order.
        </p>
        <div className="hero-actions">
          <Link className="button" href="/login">Get started <span aria-hidden="true">→</span></Link>
          <Link className="button button-outline" href="/chat">Open the ordering chat</Link>
        </div>
        <p className="microcopy">Free demo · No real orders · Optional AI-assisted search</p>
        <div className="hero-art" aria-hidden="true">
          <div className="sun-disc" />
          <div className="plate plate-one"><span>🥗</span></div>
          <div className="plate plate-two"><span>🍛</span></div>
          <div className="plate plate-three"><span>🥟</span></div>
          <div className="art-note">A little of<br />everything.</div>
        </div>
      </section>

      <section className="trust-section" aria-labelledby="trust-title">
        <div className="section-heading">
          <p className="eyebrow">Made for your table</p>
          <h2 id="trust-title">You choose. Genie helps.</h2>
        </div>
        <div className="feature-grid">
          {highlights.map(item => (
            <article className="feature-card" key={item.number}>
              <span className="feature-number">{item.number}</span>
              <h3>{item.title}</h3>
              <p>{item.copy}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
