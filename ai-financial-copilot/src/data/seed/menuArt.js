// Ilustrasi SVG bawaan untuk menu tanpa foto (dipindahkan apa adanya dari prototype).
export const menuArt = (a, b, drink) =>
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#e9eef4"/>${drink ? `<path d="M58 14h44l-7 66H65z" fill="#fff"/><path d="M61 30h38l-5 46H66z" fill="${a}"/><rect x="68" y="34" width="13" height="13" rx="3" fill="#fff8"/><path d="M84 40L104 4" stroke="${b}" stroke-width="4"/>` : `<circle cx="80" cy="45" r="40" fill="#fff"/><ellipse cx="72" cy="47" rx="27" ry="20" fill="${a}"/><ellipse cx="94" cy="38" rx="17" ry="12" fill="${b}"/><circle cx="96" cy="60" r="7" fill="#4f9d5d"/><circle cx="66" cy="42" r="3" fill="#dc4c4c"/>`}</svg>`
  );

export const defaultMenuArt = (category) => menuArt("#c9d3e3", "#8d9db6", category == "Minuman");
