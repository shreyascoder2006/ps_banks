import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Send,
  FileText,
  Mail,
  BarChart2,
  Settings,
  Upload,
  CreditCard,
  ArrowLeft,
} from 'lucide-react';
import { cn } from '../utils/cn';
import { PS_BANKS_URL } from '../services/psBanks';

const navItems = [
  { name: 'Dashboard',    href: '/dashboard',     icon: LayoutDashboard },
  { name: 'Sequences',    href: '/sequences',     icon: Send },
  { name: 'Templates',    href: '/templates',     icon: FileText },
  { name: 'Import Lists', href: '/import-lists',  icon: Upload },
  { name: 'Email Accounts', href: '/email-accounts', icon: Mail },
  { name: 'Analytics',     href: '/analytics',     icon: BarChart2 },
  { name: 'Billing',       href: '/billing',       icon: CreditCard },
  { name: 'Settings',      href: '/settings',      icon: Settings },
];

export const Sidebar: React.FC = () => {
  return (
    <div className="flex h-full w-48 flex-col border-r border-gray-200 bg-white shrink-0">
      <div className="flex h-16 items-center px-4 border-b border-gray-200">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded bg-primary-600">
            <Send className="h-5 w-5 text-white" />
          </div>
          <span className="text-lg font-bold text-gray-900 tracking-tight">MailSequence</span>
        </div>
      </div>
      <nav className="flex-1 space-y-1 px-2 py-4 overflow-y-auto">
        {navItems.map((item) => (
          <NavLink
            key={item.name}
            to={item.href}
            className={({ isActive }) =>
              cn(
                'group flex items-center rounded-md px-2 py-2 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-primary-50 text-primary-700'
                  : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
              )
            }
          >
            {({ isActive }) => (
              <>
                <item.icon
                  className={cn(
                    'mr-3 h-5 w-5 flex-shrink-0',
                    isActive ? 'text-primary-700' : 'text-gray-400 group-hover:text-gray-500'
                  )}
                  aria-hidden="true"
                />
                {item.name}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-gray-200 p-2">
        <a
          href={PS_BANKS_URL}
          className="flex items-center rounded-md px-2 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 hover:text-gray-900"
        >
          <ArrowLeft className="mr-3 h-5 w-5 flex-shrink-0 text-gray-400" aria-hidden="true" />
          Back to ps_banks
        </a>
      </div>
    </div>
  );
};
