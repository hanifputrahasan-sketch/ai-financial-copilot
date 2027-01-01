import React from "react";
import Icon from "../Icon.jsx";
import NavButton from "./NavButton.jsx";
import { useSidebarTooltip } from "./useSidebarTooltip.js";
import { useAppActions, useAppState } from "../../app/AppStore.jsx";
import { NAV_ITEMS, PAGE, SIDEBAR_GROUPS } from "../../app/navigation.js";
import { demoBusiness, demoUser } from "../../data/demoIdentity.js";
import { useAuth } from "../../features/auth/AuthContext.jsx";

const TOGGLE_LABEL = "Ciutkan atau lebarkan sidebar";

function initialsOf(name, fallback) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || fallback;
}

export default function Sidebar() {
  const { page, unread } = useAppState();
  const { navigate, toggleSidebar } = useAppActions();
  const { profile, userEmail, status } = useAuth();
  const { tip, bind, hide } = useSidebarTooltip();

  const businessName = profile?.business?.name || demoBusiness.name;
  const businessInitials = initialsOf(profile?.business?.name, demoBusiness.initials);
  const businessStatus = status === "authenticated" ? "Bisnis live" : demoBusiness.status;

  const userName = profile?.user?.full_name || userEmail || demoUser.name;
  const userInitials = initialsOf(profile?.user?.full_name || userEmail, demoUser.initials);
  const userRole = profile?.user?.role || demoUser.role;

  const go = (id) => () => {
    hide();
    navigate(id);
  };

  const renderItem = (id) => {
    const { label, icon, highlight, showsUnread } = NAV_ITEMS[id];
    return (
      <NavButton
        key={id}
        icon={icon}
        label={label}
        active={page === id}
        extraClass={highlight ? "ai_" : ""}
        onClick={go(id)}
        {...bind(label)}
      >
        {showsUnread && unread > 0 && (
          <em className="bdg" aria-label={`${unread} belum dibaca`}>
            {unread}
          </em>
        )}
      </NavButton>
    );
  };

  return (
    <>
      <aside id="side" aria-label="Navigasi utama">
        <div className="top">
          <NavButton
            icon="panel-left"
            extraClass="col"
            onClick={() => {
              hide();
              toggleSidebar();
            }}
            {...bind(TOGGLE_LABEL)}
          />
          <b className="mk">
            <Icon name="trending-up" />
          </b>
          <div className="brand">
            AI Financial Co-Pilot<small>Untuk UMKM</small>
          </div>
        </div>
        <div className="biz" {...bind(businessName)}>
          <b className="bav">{businessInitials}</b>
          <span>
            {businessName}
            <small>{businessStatus}</small>
          </span>
        </div>
        {SIDEBAR_GROUPS.map((group) => (
          <React.Fragment key={group.title}>
            <div className="g">{group.title}</div>
            {group.pages.map(renderItem)}
          </React.Fragment>
        ))}
        <NavButton
          style={{ marginTop: "auto" }}
          active={page === PAGE.ACCOUNT}
          onClick={go(PAGE.ACCOUNT)}
          {...bind(NAV_ITEMS[PAGE.ACCOUNT].label)}
        >
          <b className="bav">{userInitials}</b>
          <span>
            {userName}
            <small>{userRole}</small>
          </span>
        </NavButton>
      </aside>
      {tip && (
        <div id="stip" role="tooltip" style={{ left: tip.left, top: tip.top }}>
          {tip.label}
        </div>
      )}
    </>
  );
}
