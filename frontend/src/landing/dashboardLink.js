import { createContext, useContext } from 'react';

/**
 * How landing-page links reach the dashboard. Links go straight to the
 * console route, mapping "/" to "/overview" where the console index lives.
 */
const resolveDashboardPath = (path = '/overview') => (path === '/' ? '/overview' : path);

export const DashboardLinkContext = createContext({
  isAuthenticated: true,
  link: (path = '/overview') => ({ to: resolveDashboardPath(path) }),
});

export const useDashboardLink = () => useContext(DashboardLinkContext);

export function makeDashboardLink(isAuthenticated = true) {
  return {
    isAuthenticated,
    link: (path = '/overview') => ({ to: resolveDashboardPath(path) }),
  };
}
