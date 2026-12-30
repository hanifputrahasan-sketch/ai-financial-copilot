import React from "react";

// Merender SVG sendiri dari data lucide (dimuat lewat CDN di index.html).
// Sengaja tanpa atribut data-lucide agar lucide.createIcons() milik prototype tidak menimpa node React.
const toPascalCase = (name) => name.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase());
const toCamelCase = (name) => name.replace(/-(\w)/g, (_, c) => c.toUpperCase());
const toProps = (attrs) => Object.fromEntries(Object.entries(attrs).map(([k, v]) => [toCamelCase(k), v]));

export default function Icon({ name }) {
  const node = window.lucide?.icons?.[toPascalCase(name)];
  if (!node) return null;
  const [, attrs, children] = node;

  return (
    <svg {...toProps(attrs)} className={`lucide lucide-${name}`} aria-hidden="true">
      {children.map(([Tag, childAttrs], i) => (
        <Tag key={i} {...toProps(childAttrs)} />
      ))}
    </svg>
  );
}
