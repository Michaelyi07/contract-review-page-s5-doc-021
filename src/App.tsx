/** App shell: mounts the review page at the ordered path
 *  /doc/contracts/:id/review (订单点名路径).
 *  其他路径给一个最小导航页，方便本地手工验收（直接开根路径会看到链接）。 */
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import ReviewPage from './ReviewPage';
import { MOCK_DOCUMENT_ID, PERF_DOCUMENT_ID } from './mockApi';

function Home() {
  return (
    <div className="home" data-testid="home">
      <h1>合同核对（虚构演示）</h1>
      <p>
        工作台页面路径：<code>/doc/contracts/:id/review</code>
      </p>
      <p>
        <Link to={`/doc/contracts/${MOCK_DOCUMENT_ID}/review`} data-testid="open-review">
          打开示例合同核对页（{MOCK_DOCUMENT_ID}，12 页）
        </Link>
      </p>
      <p>
        <Link to={`/doc/contracts/${PERF_DOCUMENT_ID}/review`} data-testid="open-review-30p">
          打开 30 页性能验证合同（{PERF_DOCUMENT_ID}）
        </Link>
      </p>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/doc/contracts/:id/review" element={<ReviewPage />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  );
}
