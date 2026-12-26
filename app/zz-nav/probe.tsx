"use client";
import { useEffect } from "react";
import { useAdminNavigation } from "@/components/admin-nav";
export function Probe() { const { open } = useAdminNavigation(); useEffect(() => { (window as unknown as { zz: typeof open }).zz = open; }, [open]); return null; }
