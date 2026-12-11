import type { Metadata } from 'next';
import './globals.css';
export const metadata:Metadata={title:'AIccountants · Finance operations',description:'Financial reviews, independent source checks, and a clear record of every run.'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>;}
