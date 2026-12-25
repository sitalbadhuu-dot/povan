import {
  Armchair, Baby, BookOpen, BrickWall, Car, CookingPot, Cpu, Dumbbell, Factory, Laptop, Network, Package, PenLine, Printer, Refrigerator, Shirt, ShoppingBasket, Smartphone, Sparkles, Sprout, Stethoscope, Wrench, type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  c_electronics: Cpu, c_laptops: Laptop, c_network: Network, c_printers: Printer, c_mobiles: Smartphone, c_appliances: Refrigerator, c_fashion: Shirt, c_beauty: Sparkles, c_grocery: ShoppingBasket, c_home: CookingPot,
  c_furniture: Armchair, c_stationery: PenLine, c_hardware: Wrench, c_construction: BrickWall, c_medical: Stethoscope, c_sports: Dumbbell, c_books: BookOpen, c_kids: Baby, c_automotive: Car, c_agriculture: Sprout, c_services: Factory,
};
/** Icon of a category; a sub-category without its own icon uses its parent's (ids start with the parent's id). */
export const categoryIcon = (id: string): LucideIcon => ICONS[id] ?? ICONS[id.split('_').slice(0, 2).join('_')] ?? Package;
