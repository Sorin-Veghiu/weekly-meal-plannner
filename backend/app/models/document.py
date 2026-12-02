from sqlmodel import JSON, Column, Field, SQLModel


class DocumentRow(SQLModel, table=True):
    """One synced document (a recipe variant, the week plan, or preferences)."""

    __tablename__ = "documents"

    kind: str = Field(primary_key=True, max_length=16)
    key: str = Field(primary_key=True, max_length=64)
    data: dict = Field(sa_column=Column(JSON, nullable=False))
    updated_at: int = Field(index=True, description="Client timestamp in ms; last write wins")
