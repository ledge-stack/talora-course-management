import './courses.css';

export default function CourseLoading() {
  return (
    <div className="study-workspace" role="status">
      <p>Loading courses…</p>
      <div className="study-overview-grid" aria-hidden="true">
        <div className="study-panel study-placeholder" />
        <div className="study-panel study-placeholder" />
      </div>
    </div>
  );
}
