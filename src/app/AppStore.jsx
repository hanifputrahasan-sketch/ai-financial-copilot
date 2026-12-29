import React, { createContext, useContext, useLayoutEffect, useMemo, useReducer, useRef } from "react";
import { appReducer, initialState } from "./appReducer.js";
import { legacy } from "../legacy/bridge.js";

const StateContext = createContext(null);
const ActionsContext = createContext(null);

export function AppProvider({ children }) {
  const [state, dispatch] = useReducer(appReducer, initialState);
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);

  const actions = useMemo(
    () => ({
      navigate(to) {
        const { page } = stateRef.current;
        const guard = to === page ? null : legacy.getLeaveGuard(page);
        dispatch(guard ? { type: "askLeave", pending: { to, ...guard } } : { type: "navigate", to });
      },
      confirmLeave() {
        const pending = stateRef.current.pendingLeave;
        if (!pending) return;
        pending.discard();
        dispatch({ type: "navigate", to: pending.to });
      },
      cancelLeave: () => dispatch({ type: "cancelLeave" }),
      toggleSidebar: () => dispatch({ type: "toggleSidebar" }),
      toggleMenu: () => dispatch({ type: "toggleMenu" }),
      closeMenu: () => dispatch({ type: "closeMenu" }),
      setUnread: (count) => dispatch({ type: "setUnread", count }),
    }),
    []
  );

  return (
    <ActionsContext.Provider value={actions}>
      <StateContext.Provider value={state}>{children}</StateContext.Provider>
    </ActionsContext.Provider>
  );
}

export const useAppState = () => useContext(StateContext);
export const useAppActions = () => useContext(ActionsContext);
