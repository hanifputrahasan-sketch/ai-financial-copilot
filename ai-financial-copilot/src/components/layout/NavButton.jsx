import React from "react";
import Icon from "../Icon.jsx";

export default function NavButton({ icon, label, title, active, extraClass, onClick, children, ...rest }) {
  const className = [active && "on", extraClass].filter(Boolean).join(" ");
  return (
    <button type="button" className={className} title={title} onClick={onClick} {...rest}>
      {icon && <Icon name={icon} />}
      {label && <span>{label}</span>}
      {children}
    </button>
  );
}
