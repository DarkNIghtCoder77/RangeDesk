const nav = document.querySelector("#nav");
const menu = document.querySelector("#menu");
function toggleMenu(open) {
  nav.classList.toggle("open", open);
  menu.setAttribute("aria-expanded", String(open));
}
menu.addEventListener("click", () => toggleMenu(!nav.classList.contains("open")));
document.addEventListener("click", (event) => {
  if (!menu.contains(event.target)) toggleMenu(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && nav.classList.contains("open")) {
    toggleMenu(false);
    menu.focus();
  }
});

const switches = Array.from(document.querySelectorAll(".switch button"));
function showPlatform(selected) {
  switches.forEach((button) => {
    const visible = button === selected;
    button.setAttribute("aria-pressed", String(visible));
    document.getElementById(button.getAttribute("aria-controls")).hidden = !visible;
  });
}
switches.forEach((button) => button.addEventListener("click", () => showPlatform(button)));
if (switches.length) showPlatform(switches[0]);

const viewer = document.querySelector("#viewer");
const preview = viewer.querySelector("img");
const caption = viewer.querySelector("p");
function display(link) {
  preview.src = link.href;
  preview.alt = caption.textContent = link.querySelector("img").alt;
}
document.querySelectorAll("[data-view]").forEach((link) => {
  link.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || !viewer.showModal) return;
    event.preventDefault();
    display(link);
    viewer.showModal();
  });
});
viewer.addEventListener("click", (event) => {
  if (event.target === viewer || event.target.closest("button")) viewer.close();
});
viewer.addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  const images = [...document.querySelectorAll("[data-view]")].filter((link) => link.offsetWidth > 0);
  const index = images.findIndex((link) => link.href === preview.src);
  display(images[(index + (event.key === "ArrowLeft" ? -1 : 1) + images.length) % images.length]);
});
