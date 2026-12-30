import React from "react";
import NavButton from "./NavButton.jsx";
import { useAppActions, useAppState } from "../../app/AppStore.jsx";
import { BOTTOM_NAV, NAV_ITEMS } from "../../app/navigation.js";
import { legacy } from "../../legacy/bridge.js";

export default function BottomNav() {
  const { page } = useAppState();
  const { navigate } = useAppActions();

  return (
    <nav className="bot" id="bot">
      {BOTTOM_NAV.map((item) =>
        item.action === "add-transaction" ? (
          <NavButton key={item.action} icon={item.icon} label={item.label} onClick={legacy.openTransactionForm} />
        ) : (
          <NavButton
            key={item.page}
            icon={NAV_ITEMS[item.page].icon}
            label={item.label ?? NAV_ITEMS[item.page].label}
            title={NAV_ITEMS[item.page].label}
            active={page === item.page}
            onClick={() => navigate(item.page)}
          />
        )
      )}
    </nav>
  );
}
