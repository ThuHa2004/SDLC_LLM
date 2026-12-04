import React from 'react';

export default function PreviewFrame({ url }) {
  if (!url) {
    return (
      <div className="muted">
        Website chưa được kích hoạt tên miền công khai.
      </div>
    );
  }

  return (
    <div className="preview">

      <div className="preview-bar">

        <span className="muted">
          {url}
        </span>

        <a
          className="btn small ghost"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
        >
          Mở tab mới ↗
        </a>

      </div>

      <iframe
        key={url}
        title="preview"
        src={url}
        sandbox="allow-scripts allow-forms allow-same-origin"
      />

    </div>
  );
}