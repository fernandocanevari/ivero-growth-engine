import { Fragment, useState } from "react";
import { motion } from "framer-motion";
import { ChevronDown, Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NAV_COPY } from "@/content/landing";

const Navbar = () => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <motion.nav
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="fixed top-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-md border-b border-gray-200 shadow-sm"
    >
      <div className="container mx-auto px-6 py-4 flex items-center justify-between">
        <a href="/" className="font-display text-2xl font-bold text-gradient">
          Ivero
        </a>

        {/* Desktop nav */}
        <div className="hidden md:flex items-center gap-8">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-2 text-sm font-medium text-ivero-dark/70 hover:text-ivero-dark data-[state=open]:text-ivero-dark transition-colors">
                {NAV_COPY.triggerLabel}
                <ChevronDown className="w-4 h-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[18rem] bg-white border-gray-200 rounded-md text-ivero-dark shadow-sm">
              {NAV_COPY.items.map((link) => (
                <Fragment key={link.key}>
                  {"dividerBefore" in link && link.dividerBefore && <div className="my-1 border-t border-gray-200" />}
                  <DropdownMenuItem asChild className="flex flex-col items-start text-left w-full cursor-pointer hover:bg-ivero-dark/5 focus:bg-ivero-dark/5 focus:text-ivero-dark">
                    <a href={link.href} className="flex flex-col items-start text-left w-full gap-1 px-3 py-2">
                      <span className="text-sm font-medium text-ivero-dark">{link.label}</span>
                      <span className="text-xs text-ivero-dark/60">{link.subtitle}</span>
                    </a>
                  </DropdownMenuItem>
                </Fragment>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <a
            href="/login"
            className="text-sm font-medium text-ivero-dark px-3 py-1.5 rounded-full border border-ivero-dark/15 hover:border-ivero-dark/40 hover:bg-ivero-dark/5 transition-all"
          >
            {NAV_COPY.loginLabel}
          </a>
          <Button variant="hero" size="sm" className="px-6" asChild>
            <a href="/preview">{NAV_COPY.ctaLabel}</a>
          </Button>
        </div>

        {/* Mobile toggle */}
        <button
          className="md:hidden text-ivero-dark"
          onClick={() => setIsOpen(!isOpen)}
          aria-label="Toggle menu"
        >
          {isOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {/* Mobile menu */}
      {isOpen && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          className="md:hidden border-t border-gray-200 bg-white"
        >
          <div className="container mx-auto px-6 py-4 flex flex-col gap-4">
            {NAV_COPY.items.map((link) => (
              <a
                key={link.key}
                href={link.href}
                className="text-sm font-medium text-ivero-dark/70 hover:text-ivero-dark transition-colors py-2"
                onClick={() => setIsOpen(false)}
              >
                {link.label}
              </a>
            ))}
            <a
              href="/login"
              className="text-sm font-medium text-ivero-dark py-2 mt-1 pt-3 border-t border-ivero-dark/10"
              onClick={() => setIsOpen(false)}
            >
              {NAV_COPY.loginLabel}
            </a>
            <Button variant="hero" size="sm" className="px-6 w-fit" asChild>
              <a href="/preview" onClick={() => setIsOpen(false)}>{NAV_COPY.ctaLabel}</a>
            </Button>
          </div>
        </motion.div>
      )}
    </motion.nav>
  );
};

export default Navbar;
