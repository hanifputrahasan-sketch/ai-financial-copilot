import React from "react";

export default function Icon({ name, className = "" }) {
  return <i data-lucide={name} className={className} aria-hidden="true" />;
}
