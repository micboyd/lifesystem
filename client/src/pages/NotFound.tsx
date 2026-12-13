import { BarButton, Eyebrow } from '../components/Blok'

/** A link that goes nowhere: say so plainly and offer the two ways back. */
export default function NotFound() {
    return (
        <main className="px-5 pb-24 pt-16 sm:px-10 sm:pt-24">
            <div className="max-w-[640px]">
                <Eyebrow>404</Eyebrow>
                <h1 className="mt-3.5 text-[36px] font-normal leading-[1.05] tracking-[-0.035em] sm:text-[56px]">That page isn’t here.</h1>
                <p className="mt-4 text-[15px] text-neutral-600 sm:text-[17px]">
                    It may have moved when the app was reorganised. Search for it from the menu, or head back to today.
                </p>
                <div className="mt-8 flex flex-wrap gap-2">
                    <BarButton solid to="/">
                        Back to Today
                    </BarButton>
                    <BarButton onClick={() => document.querySelector<HTMLButtonElement>('[aria-label="Open menu"]')?.click()}>Open the menu</BarButton>
                </div>
            </div>
        </main>
    )
}
