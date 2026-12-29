import React from "react";
import { useAppActions } from "../../app/AppStore.jsx";

export default function Shade() {
  const { closeMenu } = useAppActions();
  return <div className="shade" onClick={closeMenu} />;
}
