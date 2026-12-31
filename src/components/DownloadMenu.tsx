import { Download } from 'lucide-react'
import { Menu } from './Menu'

/** One download icon that opens the list of file formats. */
export const DownloadMenu = ({ label, options }: { label: string; options: [name: string, save: () => void][] }) =>
  <Menu label={label} className="download" buttonClass="icon-button" button={<Download size={20} />} options={options} />
