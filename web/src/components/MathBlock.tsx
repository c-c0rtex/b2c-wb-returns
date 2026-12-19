import katex from "katex";

interface MathBlockProps {
  tex: string;
}

export default function MathBlock({ tex }: MathBlockProps) {
  const html = katex.renderToString(tex, {
    displayMode: true,
    throwOnError: false,
    strict: false,
  });
  return (
    <div
      className="overflow-x-auto py-1 text-[#161614]"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
